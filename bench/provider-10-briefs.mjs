import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';

const briefs = [
  'Tạo video TikTok 30 giây giải thích vì sao bàn phím cơ có cảm giác gõ khác nhau. Dành cho người mới; nêu sự khác biệt giữa công tắc tuyến tính và tactile bằng hình ảnh trực quan, không đưa số liệu không có nguồn.',
  'Tạo video TikTok 30 giây hướng dẫn bật xác thực hai bước cho tài khoản cá nhân. Giải thích mật khẩu và mã xác minh bảo vệ hai lớp ra sao; không nêu tên menu thay đổi theo ứng dụng.',
  'Tạo video TikTok 30 giây giải thích quy trình sao lưu ảnh gia đình theo nguyên tắc có nhiều bản sao ở các nơi khác nhau. Dùng ví dụ dễ hiểu, không thêm con số hay tiêu chuẩn không được cung cấp.',
  'Tạo video TikTok 30 giây giới thiệu cách một quán cà phê nhỏ nhận đơn vào giờ cao điểm. Kể theo hành trình từ khách gọi món tới lúc nhận đồ; tập trung vào giao tiếp và phối hợp, không bịa số liệu kinh doanh.',
  'Tạo video TikTok 30 giây giải thích cách chọn bình nước tái sử dụng và vệ sinh hằng ngày. Nhấn mạnh làm khô nắp và gioăng sau khi rửa; không đưa khuyến nghị y tế hoặc tuyên bố vật liệu không có nguồn.',
  'Tạo video TikTok 30 giây hướng dẫn người mới kiểm tra lốp xe đạp trước chuyến đi. Minh họa nhìn mặt lốp, bóp thử và dùng áp suất ghi trên thành lốp thay vì đoán một con số chung.',
  'Tạo video TikTok 30 giây giải thích vì sao chia một việc lớn thành bước bắt đầu nhỏ giúp giảm cảm giác ngại làm. Dùng ví dụ dọn bàn học; tránh khẳng định đây là phương pháp điều trị hay bảo đảm kết quả.',
  'Tạo video TikTok 30 giây giới thiệu trình quản lý mật khẩu cho người chưa từng dùng. Giải thích nó lưu mật khẩu riêng cho từng tài khoản và người dùng cần bảo vệ khóa chính; không quảng cáo sản phẩm cụ thể.',
  'Tạo video TikTok 30 giây giải thích vì sao tách giao diện khỏi dữ liệu giúp một ứng dụng dễ thay đổi hơn. Dùng ví dụ danh sách việc cần làm, thể hiện dữ liệu giữ nguyên khi đổi cách trình bày.',
  'Tạo video TikTok 30 giây hướng dẫn chuẩn bị một buổi họp ngắn: xác định mục tiêu, gửi trước tài liệu, ghi quyết định và người phụ trách. Dùng hình ảnh rõ ràng, không bịa số liệu về năng suất.',
];

const cfg = loadConfig();
const agent = new Agent(cfg, { log: () => {} });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const reportPath = path.join(cfg.root, 'bench', `provider-10-briefs-${stamp}.json`);
const report = {
  startedAt: new Date().toISOString(),
  provider: { host: new URL(cfg.router.url).host, mode: cfg.mode,
    model: cfg.router.model, chatModel: cfg.router.chatModel, codeModel: cfg.router.codeModel },
  duration: 30, format: 'tiktok', count: briefs.length, completedAt: null, cases: [],
};
const save = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
save();

for (let i = 0; i < briefs.length; i++) {
  const title = `Provider 10 brief ${String(i + 1).padStart(2, '0')}`;
  const id = agent.create(briefs[i], { title, duration: 30, format: 'tiktok', language: 'vi' });
  const started = Date.now();
  const item = { index: i + 1, id, startedAt: new Date().toISOString(), status: 'running' };
  report.cases.push(item); save();
  try {
    const result = await agent.generatePipeline(id, { from: 'storyboard' });
    const m = agent.meta(id);
    const metricsFile = path.join(agent.dir(id), 'pipeline-metrics.jsonl');
    const spans = fs.existsSync(metricsFile) ? fs.readFileSync(metricsFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => {
      try { const x = JSON.parse(line); return { phase: x.phase, status: x.status, elapsedMs: x.elapsedMs,
        inputTokens: x.usage?.inputTokens, outputTokens: x.usage?.outputTokens, errorCode: x.errorCode }; } catch { return null; }
    }).filter(Boolean) : [];
    item.status = m.status;
    item.awaiting = m.awaiting?.reason || null;
    item.validation = m.validation ? { ok: m.validation.ok, errors: m.validation.errors || [],
      warns: (m.validation.warns || []).length } : null;
    item.storyReview = m.storyReview?.status || null;
    item.production = m.production;
    item.tokens = { input: m.cost?.into || 0, output: m.cost?.out || 0, repair: m.cost?.autoRepair ?? m.cost?.selfRepair ?? 0 };
    item.repairAudit = m.repairAudit ? { callsUsed: m.repairAudit.callsUsed, callLimit: m.repairAudit.callLimit,
      attempts: (m.repairAudit.attempts || []).map(a => ({ scope: a.scope, outcome: a.outcome, stopReason: a.stopReason })) } : null;
    item.spans = spans;
    item.elapsedMs = Date.now() - started;
    item.endedAt = new Date().toISOString();
    item.resultStatus = result.status;
  } catch (error) {
    const m = agent.meta(id);
    item.status = m.status;
    item.error = String(error?.message || error).slice(0, 600);
    item.tokens = { input: m.cost?.into || 0, output: m.cost?.out || 0, repair: m.cost?.autoRepair ?? m.cost?.selfRepair ?? 0 };
    item.elapsedMs = Date.now() - started;
    item.endedAt = new Date().toISOString();
  }
  save();
  console.log(JSON.stringify({ case: item.index, id, status: item.status, elapsedSeconds: +(item.elapsedMs / 1000).toFixed(1),
    inputTokens: item.tokens?.input, outputTokens: item.tokens?.output, validationErrors: item.validation?.errors?.length,
    error: item.error || null }));
}

report.completedAt = new Date().toISOString();
report.summary = {
  ok: report.cases.filter(c => c.validation?.ok).length,
  awaiting: report.cases.filter(c => c.awaiting).length,
  errors: report.cases.filter(c => !c.validation?.ok && !c.awaiting).length,
  totalSeconds: Math.round(report.cases.reduce((n, c) => n + (c.elapsedMs || 0), 0) / 1000),
  totalInputTokens: report.cases.reduce((n, c) => n + (c.tokens?.input || 0), 0),
  totalOutputTokens: report.cases.reduce((n, c) => n + (c.tokens?.output || 0), 0),
};
save();
console.log(JSON.stringify({ reportPath, summary: report.summary }));
