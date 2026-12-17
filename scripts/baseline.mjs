#!/usr/bin/env node
/* P6 — BASELINE 10 BRIEF CỐ ĐỊNH.
   Vì sao tồn tại: kế hoạch 12/10 ghi "các ngưỡng đang phải đoán". Một ngưỡng chỉ sửa được khi có số
   để so, và số phải đến từ CÙNG một bộ đề tài qua các lần chạy — không phải từ các brief ngẫu nhiên
   mà người dùng tình cờ gửi tới.

   CHẠY MẶC ĐỊNH = MOCK (9router + TTS + STT giả trong scripts/mock-servers.mjs): đo HARNESS — phases,
   cổng, chi phí, thời gian, có MP4 hay không — và TỰ TÁI LẶP: hai lần chạy liền ra cùng một bảng,
   nên nó là cái mà CI gọi được mà không cần key, không tốn tiền, không mạng.
   NÓ KHÔNG đo chất lượng model. Muốn đo model thì thêm --real (dùng router trong .env, tốn token và
   KHÔNG tái lặp từng chữ) — bảng khi đó là số của model, có nhãn "real" ngay trong file.

   Cách dùng:
     npm run baseline                # 10 brief mock, in bảng + ghi bench/baseline.json
     npm run baseline -- --render    # thêm FFmpeg + Chromium thật, có metrics.mp4
     npm run baseline -- --real      # router thật (cần .env), 10 brief như nhau → bench/baseline-real.json
     npm run baseline -- --only 3    # chạy 3 brief đầu (dự phòng khi sửa nhanh)
     npm run baseline -- --fail-on-warn   # CI siết: metrics.lawLeft > 0 cũng tính là fail
*/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { Agent, metricsOf } from '../src/agent.mjs';

const argv = process.argv.slice(2);
const flag = k => argv.includes('--' + k);
const optVal = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

/* Bộ 10 BRIEF CỐ ĐỊNH — thứ không được đổi âm thầm: đổi một brief là đổi luôn đường cơ sở, nên mọi
   lần đổi phải kèm lý do ghi ở comment này và số liệu cũ phải được chạy lại để so.
   Bao phủ: độ dài (20→120 s), khung hình (ngang/dọc/vuông), ngôn ngữ (vi/en), loại nội dung
   (sản phẩm, công cụ CLI, số liệu, how-to, cảnh báo/an toàn, thương hiệu). */
const BRIEFS = [
  { brief: 'Video 20 giây giới thiệu đèn bàn chống cận Xiaomi cho học sinh, nêu độ rọi và giá', duration: 20, format: 'youtube', language: 'vi' },
  { brief: 'Video 30 giây giải thích vì sao skybox trong game không bao giờ tới được đích, phong cách terminal', duration: 30, format: 'youtube', language: 'vi' },
  { brief: 'Video 30 giây dọc TikTok: ba bước dùng CLI motion-agent để một prompt ra file MP4', duration: 30, format: 'tiktok', language: 'vi' },
  { brief: 'Video 45 giây giới thiệu máy lọc không khí Xiaomi Smartmi cho phòng 25 m2, nêu CADR, độ ồn và giá', duration: 45, format: 'tiktok', language: 'vi' },
  { brief: 'Video 45 giây so sánh hai gói cước lưu trữ cloud theo dung lượng và tốc độ tải lên', duration: 45, format: 'square', language: 'vi' },
  { brief: 'Video 60 giây cảnh báo an toàn: vì sao không được rút USB khi đang ghi, kèm số lần kiểm chứng', duration: 60, format: 'youtube', language: 'vi' },
  { brief: 'Video 60 giây hướng dẫn cấu hình VPN cho lập trình viên, đi theo đúng thứ tự người xem làm', duration: 60, format: 'tiktok', language: 'vi' },
  { brief: 'Video 90 giây giới thiệu dự án mã nguồn mở motion-agent cho cộng đồng lập viên', duration: 90, format: 'youtube', language: 'vi' },
  { brief: 'Video 120 giây tổng kết doanh số quý theo thị trường, cần nhiều con số và biểu đồ', duration: 120, format: 'youtube', language: 'vi' },
  { brief: 'English 30-second product teaser for a noise-cancelling earbud: battery hours and IP rating', duration: 30, format: 'tiktok', language: 'en' },
];

const only = +optVal('only', BRIEFS.length);
const list = BRIEFS.slice(0, Math.max(1, Math.min(BRIEFS.length, only)));
const real = flag('real');

const cfg = loadConfig();
const ROOT = cfg.root;   // đường dẫn repo do chính config đưa ra — tự suy từ import.meta trên Windows là hỏng (dấu / đầu pathname)

let servers = [];
const { llm, tts, stt } = real ? {} : await import('./mock-servers.mjs');
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
if (!real) {
  /* Đè ba model trống như selftest: .env của người phát triển không được lọt vào baseline, nếu không
     hai lần chạy trên hai máy sẽ ra hai đường cơ sở khác nhau mà không ai biết vì sao. */
  const [lp, tp, sp] = [await listen(llm), await listen(tts), await listen(stt)];
  servers = [llm, tts, stt];
  cfg.router = { ...cfg.router, url: `http://127.0.0.1:${lp}`, key: 'sk-mock', model: '', chatModel: '', codeModel: '' };
  cfg.tts = { ...cfg.tts, url: `http://127.0.0.1:${tp}`, key: 'tts-mock', voiceId: '' };
  cfg.deepgram = { url: `http://127.0.0.1:${sp}`, key: 'stt-mock', model: 'nova-2', language: 'vi' };
}
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = path.join(ROOT, 'bench', 'run-' + stamp);
fs.mkdirSync(runDir, { recursive: true });
cfg.projectsDir = path.join(runDir, 'projects');
cfg.cacheDir = path.join(runDir, '.cache');
cfg.qa = { preset: real ? cfg.qa?.preset : 'web', python: process.env.PYTHON_PATH || 'python' };

const rows = [];
const t0 = Date.now();
console.log(`baseline ${real ? 'REAL (router thật, không tái lặp)' : 'MOCK (đo harness)'} · ${list.length} brief · ${flag('render') ? 'kèm render' : 'không render'}`);
for (let i = 0; i < list.length; i++) {
  const b = list[i];
  const ag = new Agent(cfg, { log: m => { if (process.env.VERBOSE) console.log('   · ' + m); } });
  const id = ag.create(b.brief, { duration: b.duration, language: b.language, format: b.format, planningVersion: real ? 4 : 3 });
  const s = Date.now();
  let err = null;
  try {
    await ag.generate(id);
    if (flag('render')) await ag.render(id, { force: true });
  } catch (e) { err = String(e && e.message).slice(0, 200); }
  const m = ag.meta(id), mm = m.metrics || metricsOf(m);
  rows.push({ i: i + 1, brief: b.brief, want: b.duration, format: b.format, language: b.language, secs: Math.round((Date.now() - s) / 1000), metrics: mm, error: err, dir: id });
  const c = (x, w) => String(x == null ? '-' : x).padStart(w);
  console.log(`#${String(i + 1).padStart(2)} ${c(mm.scenes, 3)}c ${c(mm.lines, 3)}d ` +
    `${c(mm.got, 6)}s ${c(mm.driftPct == null ? null : mm.driftPct.toFixed(0) + ' %', 6)} ` +
    `loi ${c(mm.errors, 2)} luat ${c(mm.lawLeft, 2)} sua ${c(mm.rounds.repair, 2)}/${c(mm.tries.law, 2)} ` +
    `khuon ${c(mm.prim, 2)} the ${c(mm.hand, 3)} ` +
    `token ${c(mm.tokens.into, 7)}/${c(mm.tokens.out, 6)} ` +
    `${mm.mp4 ? `MP4 ${(mm.mp4.size / 1e6).toFixed(1)}MB` : '   no mp4  '} ${mm.qa === null ? '  qa-' : mm.qa ? 'PASS' : 'FAIL!'}` +
    (err ? '  ERR: ' + err.slice(0, 90) : ''));
  const out = path.join(runDir, 'project-' + String(i + 1).padStart(2, '0') + '.json');
  fs.writeFileSync(out, JSON.stringify({ id, ...b, metrics: mm, error: err, meta: { status: m.status, cost: m.cost, durationDrift: m.durationDrift } }, null, 1));
}
const total = Math.round((Date.now() - t0) / 1000);
const add = f => rows.reduce((a, r) => a + (f(r.metrics) || 0), 0);
const dump = { mode: real ? 'real' : 'mock', planningVersion: real ? 4 : 3, started: new Date().toISOString(), secs: total, render: !!flag('render'), failOnWarn: !!flag('fail-on-warn'), rows };
/* Đường dump theo CHẾ ĐỘ: `--real` mà đè lên baseline.json thì mất đường cơ sở mock mà CI so sánh,
   và hai con số (mock = chi phí harness, real = chất lượng model) vốn không cùng đơn vị. */
const dumpName = real ? 'baseline-real.json' : 'baseline.json';
const dumpPath = path.join(ROOT, 'bench', dumpName);
fs.writeFileSync(dumpPath, JSON.stringify(dump, null, 1));
console.log(`\ntong ${total}s · mp4 ${rows.filter(r => r.metrics.mp4).length}/${rows.length} · ` +
  `loi ky thuat ${add(m => m.errors)} · con luat ${add(m => m.lawLeft)} · ` +
  `sua ${add(m => m.rounds.repair)}/${add(m => m.rounds.edit)} luot · ` +
  `token ${Math.round(add(m => m.tokens.into) / 1000)}k vao / ${Math.round(add(m => m.tokens.out) / 1000)}k ra · ` +
  `khuon ${add(m => m.prim)} canh · the tu viet ${add(m => m.hand)}`);
console.log('dump: ' + dumpPath);

/* CI teeth: một brief không có metrics, còn lỗi kỹ thuật, hoặc (kèm cờ) còn luật sót là đỏ. */
const bad = rows.filter(r => r.error || !r.metrics || !r.metrics.scenes || r.metrics.errors > 0 || (flag('fail-on-warn') && (r.metrics.lawLeft || 0) > 0));
if (bad.length) { console.log('FAIL: ' + bad.map(r => '#' + r.i + ' ' + (r.error || 'thieu metrics/loi ky thuat')).join(' | ')); process.exitCode = 1; }
/* Server mock vẫn còn listen → node không tự thoát; selftest đóng chúng, ở đây cũng phải đóng,
   nếu không CI sẽ chờ tới timeout dù bảng đã in xong (đo thật: bảng ra đủ, tiến trình ngồi lại). */
for (const srv of servers) srv.close();
process.exit(process.exitCode || 0);
