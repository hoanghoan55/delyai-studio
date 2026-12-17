import fs from 'node:fs';
import path from 'node:path';
import { Agent } from '../src/agent.mjs';
import { loadConfig } from '../src/config.mjs';

const sourceReport = path.resolve('bench/provider-10-full-2026-11-02T04-52-25-306Z/report.json');
const prior = JSON.parse(fs.readFileSync(sourceReport, 'utf8'));
const cfg = loadConfig();
cfg.projectsDir = path.resolve('bench/provider-10-full-2026-11-02T04-52-25-306Z/projects');
const agent = new Agent(cfg, { log: () => {} });
const output = path.join(path.dirname(sourceReport), 'review-continuation.json');
const report = { startedAt: new Date().toISOString(), cases: [] };
const reviewCases = prior.cases.filter(c => c.validation?.ok).slice(0, Math.max(1, Number(process.env.REVIEW_CASES) || Infinity));
for (const item of reviewCases) {
  const row = { index: item.index, id: item.id, review: 'running' }, before = agent.meta(item.id).cost || {};
  try {
    const loop = await agent.stageReview(item.id, { autoPatch: true });
    const after = agent.meta(item.id).cost || {};
    row.review = { status: loop?.status, attempts: loop?.attempts, accepted: loop?.accepted,
      stop: loop?.stop || null, outstanding: loop?.routes?.length || 0,
      additionalTokens: (after.into || 0) + (after.out || 0) - (before.into || 0) - (before.out || 0),
      history: loop?.history || [] };
    if (loop?.status === 'reviewed_clear') {
      const render = await agent.render(item.id, { fps: 30, samples: 1, threads: cfg.ffmpegThreads || 2 });
      row.render = { status: 'completed', file: path.relative(cfg.root, render.out), frames: render.frames,
        fps: render.fps, width: render.width, height: render.height, seconds: render.seconds, sizeBytes: render.size };
    } else row.render = { status: 'blocked_by_review', reason: 'Chất lượng hình còn lỗi hoặc patch không chứng minh cải thiện.' };
  } catch (error) { row.error = String(error?.message || error); row.render ||= { status: 'not_reached' }; }
  report.cases.push(row); fs.writeFileSync(output, JSON.stringify(report, null, 2)); console.log(JSON.stringify(row));
}
report.completedAt = new Date().toISOString();
report.summary = { cases: report.cases.length, reviewsClear: report.cases.filter(c => c.review?.status === 'reviewed_clear').length,
  mp4: report.cases.filter(c => c.render?.status === 'completed').length };
fs.writeFileSync(output, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ output, summary: report.summary }));
