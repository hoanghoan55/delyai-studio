#!/usr/bin/env node
/* Tự kiểm tra UI React (spec 2026-10-10 §8.1 + §13): chạy độc lập — node scripts/selftest-ui.mjs [--build] */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { findLabelGlyphs } from './ui-labels.mjs';
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
let n = 0; const ok = m => { console.log('✔ ' + m); n++; };
const check = (name, fn) => { try { fn(); ok(name); } catch (e) { console.log('✘ ' + name + '\n    ' + e.message); process.exitCode = 1; } };

check('cấu trúc: web/src đủ 9 file', () => {
  for (const f of ['main.jsx', 'App.jsx', 'state.mjs', 'api.mjs', 'ui.jsx', 'Sidebar.jsx', 'Chat.jsx', 'Panel.jsx', 'styles.css'])
    assert.ok(fs.existsSync(path.join('web', 'src', f)), 'thiếu web/src/' + f);
});
check('styles: tokens + shimmer + reduced-motion', () => {
  const css = read('web', 'src', 'styles.css');
  for (const t of ['--accent', '--bg', '@keyframes shimmer', 'prefers-reduced-motion']) assert.ok(css.includes(t), 'thiếu ' + t);
  /* File CSS TỒN TẠI không nghĩa là nó được nạp. Vite chỉ phát hành .css khi có ai IMPORT nó; thiếu một
     dòng `import './styles.css'` trong main.jsx thì build vẫn xanh, dist vẫn có JS, và UI chạy TRẦN như
     đo thật 11/11 (nền trắng chữ đen, 0 file .css trong web/dist/assets). `web/dist` lại bị gitignore nên
     review không thấy được. Assert này giữ cho lỗ đó không im lặng quay lại. */
  assert.ok(/import\s+['"]\.\/styles\.css['"]/.test(read('web', 'src', 'main.jsx')), 'main.jsx không import ./styles.css → build sẽ ra UI không có da có thịt');
  const html = path.join('web', 'dist', 'app.html');
  if (fs.existsSync(html)) {
    const built = fs.readFileSync(html, 'utf8');
    const m = /href="(\/app\/assets\/app-[^"]+\.css)"/.exec(built);
    assert.ok(m && fs.existsSync(path.join('web', 'dist', m[1].replace('/app/', ''))), 'dist/app.html không link file .css nào — bản build này là UI trần');
  }
});
check('state: EventSource + dedup + NAMES + parse bước + 2 event mới', () => {
  const st = read('web', 'src', 'state.mjs');
  for (const s of ['EventSource', 'NAMES', 'bước (\\d+)', "'chat'", 'thinking', 'skill']) assert.ok(st.includes(s), 'state.mjs thiếu ' + s);
  /* useSyncExternalStore so tham chiếu bằng Object.is: setS mutate tại chỗ (Object.assign(S,…)) thì
     React không bao giờ re-render — đã xảy ra thật (sidebar trống, gõ chữ bị reset). Bắt bằng marker. */
  assert.ok(/S = \{ \.\.\.S, \.\.\.patch \}/.test(st), 'setS phải tạo object MỚI cho getSnapshot — không được Object.assign tại chỗ');
  assert.ok(!/Object\.assign\(S/.test(st), 'setS còn Object.assign(S,…) — re-render sẽ chết im');
  /* Lỗi job (cổng xuất chặn, render hỏng) phải hiện: server gửi event job/status=error, và nếu UI
     nuốt nó thì người dùng chỉ còn thấy "Đang chuẩn bị…" — lỗi thật đo 12/10 trên UI thật. */
  assert.ok(/status === 'error'/.test(st) && /ev\.error/.test(st), "state.mjs không xử lý event job 'error' — client sẽ im lặng khi bị chặn");
  assert.ok(/renderPct: undefined/.test(st), 'job lỗi mà không xoá thanh tiến trình render sẽ để lại bar treo');
});
check('panel: ExportBar có đường thoát force tường minh của người dùng', () => {
  const p = read('web', 'src', 'Panel.jsx'), a = read('web', 'src', 'api.mjs');
  assert.ok(/Vẫn xuất/.test(p) && /lawLeft/.test(p), 'Panel.jsx thiếu nút "Vẫn xuất" — cổng chặn mà không có đường cho người dùng quyết là bắt họ dùng curl');
  assert.ok(/api\.render\(s\.id, size, (force|true)\)/.test(p) || /go\(true\)/.test(p), 'nút Vẫn xuất không truyền force xuống API');
  assert.ok(/force: !!force/.test(a), 'api.mjs không gửi force lên server');
  /* 18/10: video vượt dải 50 % cũng là quyết định của người dùng ⇒ phải có NÚT tại chỗ, và ngưỡng
     không được nhân bản sang UI (server trả renderGate tính bằng đúng renderBlock). */
  const sv = read('src', 'server.mjs'), stt = read('web', 'src', 'state.mjs');
  assert.ok(/renderGate/.test(sv), 'server không trả renderGate — UI sẽ phải tự so ngưỡng thời lượng, tức source of truth thứ hai');
  assert.ok(/renderBlock/.test(sv) && /renderGate: gate \?/.test(sv), 'renderGate phải do renderBlock tính, không phải số tự viết');
  assert.ok(/longOver/.test(p) && /code === 'drift'/.test(p), 'Panel thiếu nút "vẫn xuất" cho phần THỪA thời lượng — người dùng chỉ còn đường curl');
  assert.ok(/renderGate/.test(stt), 'state.mjs không chở renderGate qua reload ⇒ nút chỉ hiện sau khi tải lại trang');
});
check('ui: 5 kinds + ThinkingBlock + SkillChips + StepList', () => {
  const ui = read('web', 'src', 'ui.jsx');
  for (const s of ['say', 'status', 'error', 'question', 'source', 'ThinkingBlock', 'SkillChips', 'details']) assert.ok(ui.includes(s), 'ui.jsx thiếu ' + s);
});
check('chat: composer + thread + /chat', () => {
  const c = read('web', 'src', 'Chat.jsx'), a = read('web', 'src', 'api.mjs');
  for (const s of ['thread', 'composer', 'Gửi', 'Dừng', 'Giọng đọc', 'ttsProviderSel']) assert.ok(c.includes(s), 'Chat.jsx thiếu ' + s);
  assert.ok(a.includes("'/api/chat'"), 'api.mjs không gọi /chat');
  assert.ok(read('web', 'src', 'state.mjs').includes('ttsProvider'), 'state.mjs thiếu ttsProvider — send() không gửi lựa chọn giọng đọc');
});
check('ui: select duration có 90/120 và KHÔNG còn 180 (trần 2 phút)', () => {
  const c = read('web', 'src', 'Chat.jsx');
  assert.ok(/\[15, 30, 45, 60, 90, 120\]/.test(c), 'select duration chưa đúng nấc 2 phút: ' + (/\[\d+(, \d+)+\]/.exec(c) || ['—'])[0]);
  assert.ok(!/180/.test(c), 'Chat.jsx vẫn còn 180 — trần đã hạ về 120, để người dùng chọn 3 phút rồi bị server kẹp là nói dối');
});
check('panel: Player + canvas + mute + render', () => {
  const p = read('web', 'src', 'Panel.jsx');
  for (const s of ['MotionRuntime.Player', 'canvas', 'mute', 'preview', 'storyboard', 'code', 'checks']) assert.ok(p.includes(s), 'Panel.jsx thiếu ' + s);
});
check('server: dist tại / + /app/ + /web/ giữ cho headless', () => {
  const h = read('src', 'http.mjs');
  assert.ok(h.includes("path.join(cfg.root, 'web', 'dist')"), 'http.mjs chưa phục vụ dist');
  assert.ok(h.includes("'/app/'") && h.includes("'/web/'"), 'thiếu prefix /app/ hoặc /web/');
});
check('panel: dải khung hình critic là BẰNG CHỨNG nhìn thấy, không phải DOM tồn tại', () => {
  /* Đo thật 12/10 trên project TikTok: bản đầu gắn loading="lazy" cho <img> của critic/sN.jpg → ảnh không
     bao giờ được xin (naturalWidth=0, hộp co còn 2px) dù curl trả 200. "Có trong DOM" ≠ "người dùng thấy". */
  const p = read('web', 'src', 'Panel.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(p, /criticframes/, 'Panel không render dải khung hình của critic');
  assert.match(p, /meta\.critique\.files/, 'Panel phải dùng manifest khung/sequence thật của critic');
  assert.match(p, /\/projects\/\$\{s\.id\}\/\$\{f\.file\}/, 'ảnh phải dẫn tới file trong manifest');
  assert.ok(!/loading="lazy"/.test(p), 'loading="lazy" làm ảnh trong hộp co (0×0) không bao giờ tải — bỏ lazy');
  assert.match(css, /\.criticframes img\{[^}]*min-width/, '.criticframes img phải có min-width để hộp không sập trước khi ảnh kịp có kích thước');
  /* Hình phải đi kèm số đo của chính nó: shape + drift là cách người dùng biết critic nhìn khung nào. */
  assert.match(p, /meta\.critique\.shape/, 'Panel không hiện kích thước khung mà critic đã chấm');
  assert.match(p, /meta\.critique\.drift/, 'Panel không nói timeline lệch hình thật bao nhiêu');
});
check('sidebar: nút xóa có thật và không lồng nút trong nút', () => {
  const sb = read('web', 'src', 'Sidebar.jsx'), a = read('web', 'src', 'api.mjs'), st = read('web', 'src', 'state.mjs');
  assert.match(sb, /className="prm"/, 'Sidebar không có nút xóa');
  assert.match(sb, /<div key=\{p\.id\} className="prow">/, 'dòng project phải là .prow chứa HAI nút — lồng button trong button là HTML sai');
  assert.ok(!/<button[^>]*className=\{?'?pitem[^>]*>\s*<button/.test(sb), 'vẫn còn <button> lồng trong <button>');
  /* KHÔNG disable theo meta.status: project chết giữa đường để lại meta.status='running' vĩnh viễn
     (8 project kẹt đo 13/10), nên khóa theo nhãn cũ = không bao giờ xóa được. Cổng thật nằm ở server
     (map `running`), UI chỉ việc nói lỗi xuống toast — người dùng vẫn thấy "đang chạy, dừng trước". */
  assert.ok(!/disabled=\{RUNNING/.test(sb), 'nút xóa disable theo meta.status sẽ khóa vĩnh viễn project kẹt — cổng thật là 409 của server');
  assert.match(sb, /setS\(\{ toast: e\.message/, '409 từ server phải xuống toast, nếu không người dùng bấm ✕ mà không hiểu vì sao không xóa');
  assert.match(sb, /confirm\(/, 'xóa là hành động không hoàn tác — phải có xác nhận');
  assert.match(sb, /removeProject/, 'Sidebar không gọi removeProject — nút xóa chỉ là đồ trang trí');
  const css = read('web', 'src', 'styles.css');
  assert.match(css, /\.prow\{/, '.prow chưa có trong styles.css — dòng project render trần là bug đã xảy ra một lần');
  assert.match(css, /\.prm\{/, '.prm chưa có trong styles.css — nút xóa không có da có thịt');
  assert.match(a, /method: 'DELETE'/, 'api.mjs không gọi DELETE');
  assert.match(st, /export async function removeProject/, 'state.mjs thiếu removeProject');
  assert.match(st, /projects: \(S\.projects \|\| \[\]\)\.filter/, 'removeProject phải xóa khỏi list ngay, không đợi refresh');
});
/* Task 4: project kẹt giữa pha (tone 'mid' = không ready/running/error) phải có ĐƯỜNG SỐNG khác ngoài ✕.
   Nút nằm BÊN CẠNH nút xóa trong cùng .prow — không được lồng vào nút chọn project (check Task 1 đã khóa),
   và không được disable theo meta.status (Task 1: project kẹt mang nhãn running vĩnh viễn). */
check('sidebar: project kẹt có nút "chạy tiếp", không chỉ có xóa', () => {
  const sb = read('web', 'src', 'Sidebar.jsx'), a = read('web', 'src', 'api.mjs'), st = read('web', 'src', 'state.mjs');
  assert.match(sb, /presume/, 'thiếu nút chạy tiếp cho 8 project đang kẹt giữa pha');
  assert.match(sb, /tone === 'mid'/, 'nút chạy tiếp phải chỉ hiện ở project giữa pha (mid), không phải project ready');
  assert.ok(!/<button[^>]*className=\{?'?pitem[^>]*>\s*<button/.test(sb), 'nút chạy tiếp bị lồng trong nút chọn project — HTML sai và click sẽ bị selectProject nuốt');
  assert.ok(!/disabled=\{RUNNING/.test(sb), 'presume disable theo nhãn running = không bao giờ bấm được trên project kẹt');
  assert.match(sb, /resumeProject/, 'Sidebar không gọi resumeProject — nút chạy tiếp chỉ là đồ trang trí');
  const css = read('web', 'src', 'styles.css');
  assert.match(css, /\.presume\{/, '.presume chưa có quy tắc CSS — nút hiện trong DOM nhưng không có da có thịt (bài học main.jsx)');
  assert.match(a, /\/resume/, 'api.mjs không gọi /resume');
  assert.match(st, /export async function resumeProject/, 'state.mjs thiếu resumeProject');
  /* Điểm nối do SERVER chọn (theo artefact) — UI không được tự đoán rồi gửi lên. */
  assert.match(st, /r\.from/, 'resumeProject phải nói cho người dùng biết server đã chọn bước nào');
});
/* Lượt HỎI LẠI (đêm 13/10) có trạng thái riêng. Project awaiting_input chưa có gì trên đĩa, nên hai thứ
   phải đúng: nhãn nói "chờ bạn trả lời" (không rơi vào 'mới' — người dùng sẽ không bao giờ biết có câu
   hỏi đang đợi), và nút "chạy tiếp" phải BIẾN MẤT (resume = pipeline = dựng tiếp không cần câu trả lời,
   tức là đúng cái bulldozer 199k token vừa bỏ). */
check('sidebar: awaiting_input có nhãn, và không còn nút "chạy tiếp" để tự bulldozer', () => {
  const sb = read('web', 'src', 'Sidebar.jsx');
  assert.match(sb, /awaiting_input:\s*'chờ bạn trả lời'/, 'STATUS thiếu nhãn awaiting_input — chip sẽ in raw key hoặc rơi vào "mới"');
  /* Luật "còn dở" dời sang ui.jsx isStuck (một nguồn cho cả sidebar lẫn khung chat), nên cái chặn
     "đang chờ trả lời thì không được có nút chạy tiếp" giờ nằm ở DANH SÁCH LOẠI trừ — phải khoá ở đó,
     không khoá ở câu chữ của sidebar nữa. */
  const u = read('web', 'src', 'ui.jsx');
  assert.match(u, /export const isStuck[\s\S]{0,220}'awaiting_input'/, 'isStuck phải loại awaiting_input: có nút chạy tiếp là dựng video không cần câu trả lời');
  assert.match(sb, /isStuck\(st\)[\s\S]{0,160}presume/, 'nút chạy tiếp của sidebar phải do isStuck quyết');
  assert.match(sb, /STATUS\[st\] \|\| st \|\| 'mới'/, 'nhãn phải lấy từ STATUS có fallback — đổi chỗ khác là mất khóa');
});
/* Người dùng cuối không thấy các thông số nội bộ của dev như token, Exa, 9router, GPU Máy Khách. */
check('ui: ẩn các từ & thông số dev (token, Exa, 9router, GPU Máy Khách, FFmpeg Server) khỏi UI', () => {
  const p = read('web', 'src', 'Panel.jsx');
  const ch = read('web', 'src', 'Chat.jsx');
  const app = read('web', 'src', 'App.jsx');
  const ex = read('web', 'src', 'ExportModal.jsx');
  const start = p.indexOf('function Checks');
  const chkBlk = start >= 0 ? p.slice(start) : '';
  assert.ok(!chkBlk.includes('meta.cost'), 'tab Kiểm tra không được phô chi phí token nội bộ ra UI');
  for (const [name, src] of [['Panel.jsx', p], ['Chat.jsx', ch], ['App.jsx', app], ['ExportModal.jsx', ex]]) {
    assert.ok(!/\bEXA RESEARCH\b|\b9router\b|Token AI sử dụng|Token lượt này|GPU Máy Khách|FFmpeg Server/i.test(src),
      `${name} vẫn còn thuật ngữ dev hiển thị ra UI`);
  }
});
/* Hai lỗi "thiết kế trôi" đo 17/10, mỗi lỗi đều vô hình với test cũ vì chúng không phải cú pháp sai:
   (a) 13 giá trị font-size rời rạc, 89 chỗ dùng 11px — quá nhỏ cho tiếng Việt có dấu;
   (b) 7 giá trị bo góc trên DOM, không quy luật nào nối chúng với vai trò của phần tử.
   Khoá bằng TOKEN, không bằng từng selector: thêm bậc mới là phải sửa test có chủ đích.
   02/11 thế giới "Contact Sheet" (DESIGN.md) đổi bậc bo góc sang ctl 3 / card 4 và THÊM hai bậc có tên:
   --fs-display cho chữ Barlow Condensed cỡ lớn, --r-mark cho vòng phê elệ vẽ tay. Still khắt khe: mọi
   border-radius phải trỏ một token, không được là một con số px tự chọn. */
check('styles: thang chữ 5 bậc và bo góc 3 bậc, không có giá trị px rời', () => {
  const css = read('web', 'src', 'styles.css');
  for (const t of ['--fs-xs:12px', '--fs-sm:13px', '--fs-md:15px', '--fs-lg:18px', '--fs-xl:24px', '--fs-display:34px',
    '--r-ctl:3px', '--r-card:4px', '--r-pill:999px', '--r-mark:']) assert.ok(css.includes(t), 'thiếu token ' + t);
  /* font-size:0 là hợp lệ (nuốt nhãn chữ của .presume), nên chỉ cấm số dương. */
  const raw = [...css.matchAll(/font-size:\s*([1-9][0-9.]*)px/g)].map(m => m[1]);
  assert.deepEqual(raw, [], 'còn font-size px rời (' + raw.join(', ') + ') — dùng var(--fs-*)');
  const radii = new Set([...css.matchAll(/border-radius:\s*([^;}]+)/g)].map(m => m[1].trim()));
  const allowed = new Set(['var(--r-ctl)', 'var(--r-card)', 'var(--r-pill)', 'var(--r-mark)', '50%', '0',
    '0 var(--r-ctl) var(--r-ctl) 0', 'var(--r-card) var(--r-card) 0 0']);
  for (const r of radii) assert.ok(allowed.has(r), 'bo góc lạ: ' + r + ' — chỉ có ctl/card/pill (+50%, 0)');
  /* Cột chat 760px cho 87 ký tự/dòng ở 15px; ngưỡng đọc là 80. */
  assert.match(css, /max-width:700px/, 'cột chat phải ≤700px để dòng ≤80 ký tự');
});
/* Font giao diện: bốn @font-face trỏ file KHÔNG tồn tại từng làm cả UI rơi về Segoe UI (đo 17/10:
   document.fonts.check('15px "Be Vietnam Pro"') = false). File phải nằm trong repo, không chỉ trên
   máy dev — assets/fonts/*.ttf bị .gitignore chặn nên dòng `!` là thứ giữ chúng ở lại. */
check('font: Be Vietnam Pro có file thật trong repo và @font-face khớp weight', () => {
  const html = read('web', 'app.html'), gi = read('.gitignore');
  for (const w of ['Regular', 'Medium', 'SemiBold', 'Bold']) {
    const f = path.join('assets', 'fonts', `BeVietnamPro-${w}.ttf`);
    assert.ok(fs.existsSync(f), 'thiếu ' + f + ' — @font-face sẽ 404 và UI rơi về font hệ thống');
    assert.ok(gi.includes('!' + f.replace(/\\/g, '/')), '.gitignore không có dòng `!` cho ' + f + ' — clone mới sẽ không có font');
  }
  for (const w of ['400', '500', '600', '700'])
    assert.match(html, new RegExp(`BeVietnamPro-[A-Za-z]+\\.ttf'?\\) format\\('truetype'\\);font-weight:${w}`), 'thiếu @font-face weight ' + w);
  assert.ok(!/Unbounded/.test(html), 'app.html còn nạp Unbounded — UI không dùng font này nữa (video thì vẫn dùng, ở agent.mjs)');
  assert.ok(!/font-family:Unbounded/.test(read('web', 'src', 'styles.css')), 'styles.css còn .brand dùng Unbounded');
});
/* Sidebar 86 dự án × 55px = 4.730px cuộn và mỗi dòng in thêm chữ "sẵn sàng" (đo 17/10). Nhóm theo
   ngày + hàng một dòng + hai nút phụ đè mép phải. */
check('sidebar: nhóm theo ngày, hàng một dòng, nút phụ là overlay', () => {
  const sb = read('web', 'src', 'Sidebar.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(sb, /groupByDay/, 'Sidebar không nhóm dự án theo ngày');
  assert.match(sb, /createdAt/, 'nhóm ngày phải dùng createdAt có thật trong /api/projects');
  assert.match(sb, /QUIET/, 'phải có danh sách trạng thái "yên tĩnh" — 86 dòng "sẵn sàng" là tiếng ồn');
  assert.match(css, /\.pday\{/, '.pday chưa có CSS — nhãn ngày render trần');
  /* Hai nút phụ không được chia bề ngang với tên dự án: đo được tên chỉ còn 124px khi chia hàng. */
  assert.match(css, /\.prm,\.presume\{[^}]*position:absolute/, '✕ và ▶ phải là overlay, không chiếm chỗ tên dự án');
  assert.match(css, /\.prow:hover \.prm/, 'nút phụ phải hiện khi rê chuột');
  assert.match(css, /\.prow:focus-within \.prm/, 'nút phụ phải hiện khi focus bằng bàn phím — không được chỉ dùng :hover');
  assert.ok(!/min-width:7\.5em/.test(css), 'còn sàn 7.5em trên .pitem — chính là thứ bóp tên dự án');
});
/* Composer: bốn <select> thô chiếm gần hết hàng dưới ô nhập. Gộp thành một nút tóm tắt + popover. */
check('composer: cấu hình gộp vào một nút tóm tắt, popover đóng được bằng Esc', () => {
  const c = read('web', 'src', 'Chat.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(c, /function ConfigMenu/, 'Chat.jsx thiếu ConfigMenu');
  assert.match(c, /aria-expanded=\{open\}/, 'nút tóm tắt phải có aria-expanded');
  assert.match(c, /Escape/, 'popover phải đóng bằng Esc — bàn phím không được kẹt trong đó');
  assert.match(c, /pointerdown/, 'bấm ra ngoài phải đóng popover');
  assert.match(css, /\.cfg-pop\{[^}]*bottom:calc\(100% \+ 8px\)/, 'popover phải mở LÊN TRÊN — ô nhập nằm ở đáy màn hình');
  assert.ok(!/className="cfgchip" title="Tỷ lệ khung"/.test(c), 'vẫn còn <select> thô trong hàng ô nhập');
  /* DURS và ttsProviderSel là hợp đồng với server — đổi nấc là đổi thứ gửi lên. */
  assert.ok(c.includes('ttsProviderSel'), 'mất ttsProviderSel — giọng đọc không còn gửi lên');
});
/* Panel: 4 tab trộn việc người dùng làm với bằng chứng kỹ thuật. Code/log/chi phí gập vào một chỗ. */
check('panel: ba tab, kết luận đứng đầu, kỹ thuật gập trong <details>', () => {
  const p = read('web', 'src', 'Panel.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(p, /const TABS = \[\['preview', 'Xem trước'\], \['storyboard', 'Kịch bản'\], \['checks', 'Kiểm tra'\]\]/, 'phải còn đúng ba tab');
  assert.ok(!/tab === 'code'/.test(p), 'tab Code cũ vẫn còn render riêng');
  assert.match(p, /className=\{'verdict'/, 'thiếu dòng kết luận đầu tab Kiểm tra');
  assert.match(p, /Sẵn sàng xuất/, 'kết luận phải nói được "Sẵn sàng xuất"');
  assert.match(p, /className="tech"/, 'thiếu khối gập Chi tiết kỹ thuật');
  assert.match(css, /\.tech>summary/, '.tech chưa có CSS — summary render trần');
  assert.match(css, /\.verdict\.ok\{/, '.verdict.ok chưa có CSS');
  /* CodePane vẫn phải nằm TRONG tab Kiểm tra (nó chuyển nhà, không bị bỏ). */
  const iChecks = p.indexOf('function Checks'), iTech = p.indexOf('className="tech"'), iCode = p.indexOf('<CodePane s={s} d={d} />');
  assert.ok(iChecks >= 0 && iTech > iChecks && iCode > iTech, 'CodePane phải nằm trong khối .tech của Checks');
});
/* Điện thoại: panel giữ 46vh vĩnh viễn kể cả khi chỉ muốn gõ mô tả. */
check('mobile: panel là bottom sheet mặc định đóng, nút mở chỉ hiện ≤760px', () => {
  const app = read('web', 'src', 'App.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(app, /ptoggle/, 'App.jsx thiếu nút mở panel');
  assert.match(app, /sheet-open/, 'thiếu class trạng thái mở sheet');
  /* .ptoggle phải khai display:none TRƯỚC media query — cùng độ đặc hiệu thì quy tắc sau thắng
     (đã dính thật: đặt sau nên `display:none` đè mất `display:inline-flex` trong @media). */
  const iNone = css.indexOf('.ptoggle,.pback{display:none}'), iMq = css.indexOf('@media (max-width:760px)');
  assert.ok(iNone > 0 && iNone < iMq, '.ptoggle{display:none} phải đứng TRƯỚC @media 760px');
  assert.match(css, /\.panel\{position:fixed[^}]*bottom:0/, 'panel phải neo đáy trên điện thoại');
  assert.match(css, /\.sheet-open \.panel\{transform:none\}/, 'thiếu trạng thái mở sheet');
});
/* Thẻ kết quả từng in meta.duration — số người dùng ĐẶT HÀNG — ngay dưới cái player đang chạy
   0:44 của tệp 44,87s thật. Đo thật 17/10 trên project tai nghe. Từ đó, số hiển thị phải là số ĐO. */
check('độ dài video: chip và panel nói số ĐO ĐƯỢC, không phải số yêu cầu', () => {
  const u = read('web', 'src', 'ui.jsx'), c = read('web', 'src', 'Chat.jsx'), p = read('web', 'src', 'Panel.jsx');
  assert.match(u, /export const durationReadout/, 'ui.jsx thiếu durationReadout');
  assert.match(u, /render\?\.seconds/, 'phải lấy render.seconds (đo từ tệp xuất)');
  assert.match(u, /durationDrift\?\.got/, 'chưa xuất mp4 thì lấy số đo timeline, đừng im lặng');
  assert.match(u, /Math\.abs\(got - want\) >= \.5/, 'lệch dưới nửa giây thì không treo thêm nhãn rối mắt');
  assert.match(c, /const d = durationReadout\(s\.meta\)/, 'ResultCard không dùng durationReadout');
  assert.match(c, /yêu cầu \{approxSec\(d\.want\)\}/, 'lệch số thì phải nói rõ cả số yêu cầu (dạng xấp xỉ) lẫn số đo');
  assert.ok(!/\{s\.meta\?\.duration \? <Chip>\{s\.meta\.duration\}s<\/Chip>/.test(c),
    'ResultCard còn in meta.duration làm chip độ dài — đó chính là cái lỗi đã đo');
  assert.match(p, /const dur = durationReadout\(s\.meta\)/, 'Panel.Settings không dùng durationReadout');
  assert.match(p, /fmtSec\(dur\.got\)/, 'Panel vẫn in số yêu cầu khi đã có bản dựng đo được');
  /* Số đo phải nói ĐÚNG NGUỒN: project chưa xuất tệp mà tooltip ghi "đo từ tệp xuất" là bịa thêm
     một bước đã làm — đo thật 17/10 trên project preview-only (35,6s lấy từ timeline). */
  assert.match(u, /chưa xuất MP4/, 'thiếu nhãn nguồn "chưa xuất MP4" — timeline và tệp xuất là hai số đo khác nhau');
  assert.match(c, /durationSource\(d\)/, 'ResultCard phải lấy nhãn nguồn từ durationSource, không tự viết chữ');
  assert.ok(!/đo từ tệp xuất/.test(c), 'chip vẫn khẳng định "đo từ tệp xuất" bất kể nguồn đo');
});
check('refresh giữa build: ?p= giữ project đang chạy và server gửi snapshot hiện tại', () => {
  const st = read('web', 'src', 'state.mjs'), ap = read('web', 'src', 'App.jsx'), sv = read('src', 'server.mjs');
  /* MỘT logic tiến độ cho cả stream trực tiếp lẫn lần kết nối lại — hai bản sao là hai cách hiển thị
     cho cùng một trạng thái (bệnh cũ của nhãn thời lượng: ui.jsx nói một kiểu, Chat.jsx nói một kiểu). */
  assert.match(st, /export const liveLine/, 'state.mjs thiếu liveLine — dòng tiến độ bị viết lại ở hai nơi');
  assert.match(st, /export const renderPatch/, 'state.mjs thiếu renderPatch — % xuất bị tái dựng khi reconnect');
  assert.ok(!/renderTxt: `\$\{\(ev\.pct \* 100\)/.test(st.replace(/export const renderPatch[\s\S]*?;\r?\n/, '')),
    'handler stage còn tự tính renderTxt riêng thay vì dùng renderPatch');
  assert.match(st, /ev\.type === 'state'/, 'client phải đọc event state (sự thật hiện tại), không suy từ vòng đệm');
  /* Hai đầu của sợi dây: server phải phát, client phải tin. */
  assert.match(sv, /type: 'state', running: running\.get\(id\)/, 'server không gửi snapshot running/stage khi client nối lại');
  assert.ok(sv.indexOf("for (const ev of buffers.get(id) || []) res.write") < sv.indexOf("type: 'state'"),
    'snapshot phải ghi SAU vòng lặp replay trong route /events, nếu không event cũ in ra sau sẽ ghi đè sự thật hiện tại');
  assert.match(sv, /if \(ev\.type === 'stage'\) live\.set/, 'server phải nhớ stage cuối — vòng đệm 400 event bị stream tokens lấn trong pha code');
  /* URL: chọn project thì ghi, mở trang thì đọc — thiếu một trong hai là F5 vẫn mất build đang chạy. */
  assert.match(st, /history\.replaceState\(null, '', id \? `\?p=/, 'selectProject/send không ghi ?p= vào URL');
  assert.match(st, /syncUrl\(r\.id\)/, 'project vừa tạo từ câu nói phải ghi URL ngay — F5 giữa lượt đầu là mất nó');
  assert.match(ap, /projectFromUrl\(\)/, 'App không khôi phục project từ URL khi boot');
  assert.match(ap, /some\(x => x\.id === pid\)/, 'phải xác nhận id trên URL còn tồn tại (project có thể đã bị xoá)');
});

check('khung chat có nút "Chạy tiếp", và luật "còn dở" chỉ MỘT nguồn', () => {
  const u = read('web', 'src', 'ui.jsx'), sd = read('web', 'src', 'Sidebar.jsx'), c = read('web', 'src', 'Chat.jsx'), css = read('web', 'src', 'styles.css');
  assert.match(u, /export const isStuck/, 'ui.jsx phải là nguồn duy nhất của luật "project còn dở"');
  assert.match(sd, /isStuck\(st\)/, 'sidebar vẫn tự viết điều kiện riêng → hai chỗ sẽ hai hành vi');
  assert.ok(!/tone === 'mid' && st !== 'awaiting_input'/.test(sd), 'điều kiện cũ của sidebar phải nhường cho isStuck');
  assert.match(c, /function ResumeGo/, 'chat không có khối chạy tiếp — agent nói "bấm Chạy tiếp" mà nút chỉ ở sidebar, mà sidebar thì ẩn sau ☰ trên màn hẹp');
  assert.match(c, /<ResumeGo s=\{s\} \/>/, 'ResumeGo định nghĩa nhưng không được render');
  assert.match(c, /await resumeProject\(s\.id\)/, 'nút phải gọi đúng đường resume của server, không phải gửi câu chữ');
  assert.match(c, /useState\(false\);[\s\S]{0,160}if \(s\.busy/, 'hook phải đứng TRƯỚC mọi early return (rules of hooks)');
  assert.match(css, /\.resume\{/, 'thiếu style .resume — nút sẽ giống một chip phụ');
});

check('styles: không text-shadow — chữ phải sắc bằng weight/colour, không bị phát sáng', () => {
  const css = read('web', 'src', 'styles.css');
  assert.ok(!/text-shadow/.test(css), 'text-shadow quay lại trong styles.css — đo sẽ không bắt được nhưng mắt vẫn thấy chữ mờ');
});
check('styles: control kế thừa font của trang, số dùng tabular-nums', () => {
  const css = read('web', 'src', 'styles.css');
  assert.ok(/button\s*,\s*input\s*,\s*select\s*,\s*textarea\s*\{[^{}]*font:inherit/.test(css), 'thiếu rule font:inherit cho control — chữ trong input/button lệch với cả giao diện');
  assert.ok(/tabular-nums/.test(css), 'thiếu tabular-nums — số thời lượng/costs nhảy cột khi cập nhật');
  assert.match(read('web', 'src', 'Panel.jsx'), /className="[^"]*\bnum\b[^"]*"/, 'Panel chưa gắn lớp .num ở chỗ số hay đổi (thời lượng, chi phí, tiến độ render) — số sẽ nhảy cột');
});
check('jsx: không em dash và emoji trong nhãn người dùng đọc', () => {
  const bad = findLabelGlyphs(path.join('web', 'src'));
  assert.equal(bad.length, 0, 'nhãn/emote trong JSX:\n    ' + bad.join('\n    '));
});
check('Studio: shell ba vùng có separator kéo được và thao tác bàn phím', () => {
  const app = read('web', 'src', 'App.jsx'), css = read('web', 'src', 'editor', 'studio-editor.css');
  assert.match(app, /role="separator"[\s\S]*aria-valuemin="200"[\s\S]*onPointerDown/);
  assert.match(app, /onKeyDown=\{event => resizeByKey/);
  assert.match(app, /motion-agent:studio-layout/);
  assert.match(css, /studio-resizer-rail/);
  assert.match(css, /studio-resizer-dock/);
  assert.match(css, /@media\(max-width:850px\)[\s\S]*\.studio-resizer\{display:none\}/);
});

if (process.argv.includes('--build')) {
  check('build: web/dist/app.html tồn tại', () => {
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { stdio: 'inherit', shell: true });
    assert.equal(r.status, 0, 'vite build fail');
    assert.ok(fs.existsSync(path.join('web', 'dist', 'app.html')), 'web/dist/app.html chưa sinh');
  });
}
console.log(process.exitCode ? 'Có lỗi.' : `Tất cả ${n} kiểm tra UI đạt.`);
