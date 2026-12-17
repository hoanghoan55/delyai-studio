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
const selectedBriefs = briefs.slice(0, Math.max(1, Math.min(briefs.length, Number(process.env.BENCH_COUNT) || briefs.length)));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = path.join(cfg.root, 'bench', `provider-${selectedBriefs.length}-full-${stamp}`);
cfg.projectsDir = path.join(runDir, 'projects');
fs.mkdirSync(cfg.projectsDir, { recursive: true });
const agent = new Agent(cfg, { log: () => {} });
const reportPath = path.join(runDir, 'report.json');
const report = {
  startedAt: new Date().toISOString(),
  provider: { host: new URL(cfg.router.url).host, mode: cfg.mode,
    model: cfg.router.model, chatModel: cfg.router.chatModel, codeModel: cfg.router.codeModel },
  duration: 30, format: 'tiktok', count: selectedBriefs.length, render: { width: 'native-format', fps: 30, quality: 'default' },
  completedAt: null, cases: [],
};
const save = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
save();

for (let i = 0; i < selectedBriefs.length; i++) {
  const id = agent.create(selectedBriefs[i], { title: `Full pipeline brief ${String(i + 1).padStart(2, '0')}`,
    duration: 30, format: 'tiktok', language: 'vi' });
  const started = Date.now();
  const item = { index: i + 1, id, brief: selectedBriefs[i], startedAt: new Date().toISOString(), pipeline: 'running', render: { status: 'pending' } };
  report.cases.push(item); save();
  const heartbeat = setInterval(() => {
    const meta = agent.meta(id);
    const stages = Object.entries(meta.stages || {}).filter(([, value]) => value?.status === 'progress' || value?.status === 'start')
      .map(([name]) => name);
    console.log(JSON.stringify({ case: item.index, elapsedSeconds: Math.round((Date.now() - started) / 1000),
      stage: stages.at(-1) || meta.status }));
  }, 60000);
  heartbeat.unref?.();
  try {
    await agent.generatePipeline(id, { from: 'storyboard' });
    item.pipelineReturned = true;
  } catch (error) {
    item.pipelineReturned = false; item.pipelineError = String(error?.message || error).slice(0, 1000);
  } finally { clearInterval(heartbeat); }

  let meta = agent.meta(id);
  item.status = meta.status;
  item.awaiting = meta.awaiting?.reason || null;
  item.awaitingQuestion = meta.awaiting?.question || null;
  item.pipeline = meta.validation?.ok ? 'validated' : meta.awaiting ? 'blocked_input' : 'blocked_validation';
  item.validation = meta.validation ? { ok: meta.validation.ok, errors: meta.validation.errors || [],
    warns: (meta.validation.warns || []).length, motionAudit: meta.validation.motionAudit || null } : null;
  item.storyReview = meta.storyReview?.status || null;
  item.production = meta.production;
  item.tokens = { input: meta.cost?.into || 0, output: meta.cost?.out || 0,
    repair: meta.cost?.autoRepair ?? meta.cost?.selfRepair ?? 0 };
  item.pipelineElapsedMs = Date.now() - started;

  if (meta.validation?.ok) {
    item.render.status = 'running'; save();
    const renderStarted = Date.now();
    try {
      const result = await agent.render(id, { fps: 30, samples: 1, threads: cfg.ffmpegThreads || 2 });
      item.render = { status: 'completed', elapsedMs: Date.now() - renderStarted,
        file: path.relative(cfg.root, result.out), frames: result.frames, fps: result.fps,
        width: result.width, height: result.height, seconds: result.seconds, sizeBytes: result.size,
        loudness: result.finalLoudness, errors: result.errors || [] };
    } catch (error) {
      item.render = { status: 'failed', elapsedMs: Date.now() - renderStarted,
        error: String(error?.message || error).slice(0, 1000) };
    }
  } else {
    item.render.status = 'not_reached_validation';
    item.render.reason = 'Không gọi render vì validation.ok chưa đạt.';
  }
  meta = agent.meta(id);
  item.qa = meta.qa || null;
  item.tokens = { input: meta.cost?.into || 0, output: meta.cost?.out || 0,
    repair: meta.cost?.autoRepair ?? meta.cost?.selfRepair ?? 0 };
  item.endedAt = new Date().toISOString();
  item.elapsedMs = Date.now() - started;
  const metricsFile = path.join(agent.dir(id), 'pipeline-metrics.jsonl');
  item.spans = fs.existsSync(metricsFile) ? fs.readFileSync(metricsFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => {
    try { const x = JSON.parse(line); return { phase: x.phase, status: x.status, elapsedMs: x.elapsedMs,
      inputTokens: x.usage?.inputTokens, outputTokens: x.usage?.outputTokens, errorCode: x.errorCode }; } catch { return null; }
  }).filter(Boolean) : [];
  save();
  console.log(JSON.stringify({ case: item.index, id, pipeline: item.pipeline, status: item.status,
    render: item.render.status, elapsedSeconds: +(item.elapsedMs / 1000).toFixed(1),
    inputTokens: item.tokens.input, outputTokens: item.tokens.output,
    validationErrors: item.validation?.errors?.length ?? null, error: item.pipelineError || item.render.error || null }));
}

report.completedAt = new Date().toISOString();
report.summary = {
  pipelineReturned: report.cases.filter(c => c.pipelineReturned).length,
  blockedInput: report.cases.filter(c => c.pipeline === 'blocked_input').length,
  blockedValidation: report.cases.filter(c => c.pipeline === 'blocked_validation').length,
  validationPassed: report.cases.filter(c => c.validation?.ok).length,
  mp4Rendered: report.cases.filter(c => c.render.status === 'completed').length,
  renderFailedOrBlocked: report.cases.filter(c => c.render.status === 'failed').length,
  notRendered: report.cases.filter(c => c.render.status === 'not_reached_validation').length,
  totalSeconds: Math.round(report.cases.reduce((n, c) => n + (c.elapsedMs || 0), 0) / 1000),
  totalInputTokens: report.cases.reduce((n, c) => n + (c.tokens?.input || 0), 0),
  totalOutputTokens: report.cases.reduce((n, c) => n + (c.tokens?.output || 0), 0),
};
save();
console.log(JSON.stringify({ reportPath, runDir, summary: report.summary }));
