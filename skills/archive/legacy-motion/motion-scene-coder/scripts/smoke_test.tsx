/**
 * Smoke test runtime cho các recipe/layout Remotion mà KHÔNG cần trình duyệt: render SSR qua <Player> trong jsdom ở nhiều khung hình,
 * mọi layout × mọi design language × cả 9:16 và 16:9. Bắt lỗi ném ra (undefined, hook sai, props thiếu...). KHÔNG kiểm tra hình ảnh
 * trông ra sao — vẫn phải render still thật để nhìn.
 *
 * Cài (trong repo của bạn, cùng phiên bản với `remotion`):  npm i -D jsdom tsx @remotion/player@<đúng-phiên-bản-remotion>
 * Chạy:  npx tsx scripts/smoke_test.tsx ./src/recipes/Video     (đường dẫn tới module export `Video`)
 * Sửa SC bên dưới để phủ các layout của repo bạn. Lỗi tải font (403) trong sandbox không liên quan tới code và bị bỏ qua.
 */
import {JSDOM} from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body></body></html>', {pretendToBeVisual: true, url: 'http://localhost/'});
const g = globalThis as any; g.window = dom.window; g.document = dom.window.document; g.HTMLElement = dom.window.HTMLElement;
g.requestAnimationFrame = (f: any) => setTimeout(f, 16); g.cancelAnimationFrame = clearTimeout; g.FontFace = class { constructor(public family: string) {} load() { return Promise.resolve(this); } };
process.on('unhandledRejection', () => {});   // tải font bị chặn (403) trong sandbox: không liên quan tới code recipe
const React = (await import('react')).default;
const {renderToString} = await import('react-dom/server');
const {Player} = await import('@remotion/player');
const {Video} = await import(process.argv[2] ?? './recipes/Video');
const LANGS = ['neubrutalism', 'glass-dark', 'web3', 'luxury', 'playful', 'corporate', 'sale'];
const IMG = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
const mk = (id: string, layout: string, extra: any) => ({id, layout, bg_variant: 'base', on_screen: {}, ...extra});
const SC = [
  mk('a', 'hook_title', {on_screen: {headline: 'Chào mừng bạn', sub: 'một câu phụ'}}), mk('b', 'hook_question', {on_screen: {headline: 'Bạn đã thử chưa?'}}),
  mk('c', 'big_stat', {items: [{value: 1234.5, decimals: 1, suffix: '%', label: 'tăng trưởng'}]}),
  mk('d', 'stat_row', {items: [{value: 10, suffix: 'M', label: 'a'}, {value: 85, suffix: '%', label: 'b'}, {value: 3, label: 'c'}]}),
  mk('e', 'bar_chart', {items: [{label: 'A', value: 10}, {label: 'B', value: 25}, {label: 'C', value: 18}], on_screen: {unit: '%'}}),
  mk('f', 'before_after', {items: [{label: 'Trước', text: 'Lộn xộn'}, {label: 'Sau', text: 'Gọn gàng'}]}),
  mk('g', 'steps_checklist', {on_screen: {title: '3 bước'}, items: [{title: 'Một', desc: 'mô tả'}, {title: 'Hai'}, {title: 'Ba'}]}),
  mk('h', 'timeline_roadmap', {items: [{title: 'Q1', time: '2026'}, {title: 'Q2'}, {title: 'Q3'}]}),
  mk('i', 'feature_cards', {items: [{title: 'Nhanh', desc: 'rất nhanh', icon: '⚡'}, {title: 'Gọn'}]}),
  mk('j', 'icon_grid', {items: [{title: 'Web'}, {title: 'App'}, {title: 'API'}, {title: 'CLI'}]}),
  mk('k', 'quote_card', {on_screen: {quote: 'Dùng rất thích', author: 'Khách hàng'}}),
  mk('l', 'code_card', {lines: ['$ npm install', '# chú thích', 'xong!'], on_screen: {title: 'terminal'}}),
  mk('m', 'chat_demo', {items: [{from: 'user', text: 'Xin chào'}, {from: 'ai', text: 'Chào bạn, mình giúp được gì?'}]}),
  mk('n', 'image_spotlight', {image: IMG, on_screen: {caption: 'Ảnh thật'}}),
  mk('o', 'cta_end', {on_screen: {headline: 'Thử ngay', button: 'Bắt đầu', url: 'example.com'}}),
];
const D = 150, fps = 30;
const timeline = {fps, total_s: SC.length * 5, total_frames: SC.length * D, cues: [{t: 1, sfx: 'pop', gain_db: -10}],
  scenes: SC.map((s, i) => ({id: s.id, layout: s.layout, start_s: i * 5, end_s: i * 5 + 5, start_frame: i * D, duration_frames: D,
    narration: {file: `vo/${s.id}.wav`, start_s: 0.5, end_s: 3, abs_start_s: i * 5 + 0.5}, reveal_s: [0.6, 1.2, 1.8, 2.4].map((x) => i * 5 + x)}))};
let ok = 0, bad = 0; const errs = new Map<string, string>();
for (const lang of LANGS) for (const f of [5, 40, 100, 149]) {
  for (let i = 0; i < SC.length; i++) {
    const frame = i * D + f;
    try {
      const html = renderToString(React.createElement(Player as any, {component: Video, inputProps: {script: {meta: {design_language: lang}, scenes: SC}, timeline}, durationInFrames: timeline.total_frames, fps, compositionWidth: 1080, compositionHeight: 1920, initialFrame: frame, style: {width: 270}}));
      if (html.length < 800) throw new Error('markup quá ngắn: ' + html.length);
      ok++;
    } catch (e: any) { bad++; errs.set(`${SC[i].layout}/${lang}`, String(e.message).slice(0, 160)); }
  }
}
console.log(`render OK ${ok}, lỗi ${bad}`); for (const [k, v] of errs) console.log(' ✗', k, v);
// 16:9
let ok2 = 0; for (const lang of ['glass-dark', 'corporate']) for (let i = 0; i < SC.length; i++) { try { renderToString(React.createElement(Player as any, {component: Video, inputProps: {script: {meta: {design_language: lang}, scenes: SC}, timeline}, durationInFrames: timeline.total_frames, fps, compositionWidth: 1920, compositionHeight: 1080, initialFrame: i * D + 80, style: {width: 480}})); ok2++; } catch (e: any) { console.log(' ✗ 16:9', SC[i].layout, lang, String(e.message).slice(0, 120)); } }
console.log(`16:9 OK ${ok2}`);
