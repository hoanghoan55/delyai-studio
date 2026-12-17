import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve('bench/edit-real-ab-2026-10-30');
const report = JSON.parse(fs.readFileSync(path.join(root, 'results.json'), 'utf8'));
const median = values => { const a = values.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2 : null; };
const rows = report.rows, summary = { model: report.model, critic: report.critic, cases: report.cases.length, rows: rows.length, variants: {}, pairedInputReductions: [] };
for (const variant of ['project', 'scene']) {
  const r = rows.filter(x => x.variant === variant), withUsage = r.filter(x => Number.isFinite(x.usage?.total_tokens)), visual = r.filter(x => x.visual);
  summary.variants[variant] = { attempts: r.length, attemptedProvider: r.filter(x => x.beforeFrame).length, baselineInvalid: r.filter(x => x.baselineTechnicalPass === false).length, patchValid: r.filter(x => x.patchValid).length, sceneOnly: r.filter(x => x.sceneOnly).length,
    technicalPass: r.filter(x => x.technicalPass).length, rolledBack: r.filter(x => x.rolledBack).length, accepted: r.filter(x => x.accepted).length, acceptedAfterLocalAudit: r.filter(x => x.accepted && !x.localGateWouldReject && !x.layoutRegressions?.length).length,
    localGateWouldReject: r.filter(x => x.localGateWouldReject || x.layoutRegressions?.length).length,
    usageKnown: withUsage.length, usageUnknown: r.filter(x => x.beforeFrame && !x.usage).length, outputExceeded: r.filter(x => x.outputExceeded).length,
    inputMedian: median(withUsage.map(x => x.usage.prompt_tokens)), outputMedian: median(withUsage.map(x => x.usage.completion_tokens)), totalMedian: median(withUsage.map(x => x.usage.total_tokens)), secondsMedian: median(r.map(x => x.generationSeconds)),
    paidTokensKnown: withUsage.reduce((a, x) => a + x.usage.total_tokens, 0), criticTokensKnown: r.reduce((a, x) => a + (x.criticUsage?.total_tokens || 0), 0),
    visualReviewed: visual.length, visualRegressions: visual.filter(x => x.visual.regression).length, medianVisualDelta: median(visual.map(x => x.visual.afterScore - x.visual.beforeScore)) };
}
for (let i = 0; i < report.cases.length; i++) {
  const a = rows.find(x => x.caseIndex === i && x.variant === 'project'), b = rows.find(x => x.caseIndex === i && x.variant === 'scene');
  if (a?.usage?.prompt_tokens > 0 && Number.isFinite(b?.usage?.prompt_tokens)) summary.pairedInputReductions.push({ caseIndex: i, percent: 100 * (1 - b.usage.prompt_tokens / a.usage.prompt_tokens) });
}
summary.medianPairedInputReductionPercent = median(summary.pairedInputReductions.map(x => x.percent));
summary.enableByDefault = false;
summary.enableReason = 'Acceptance requires 10 reliable paired cases and a working output bound; output overruns, unknown usage, invalid baselines, and/or uncalibrated visual review prevent enablement.';
fs.writeFileSync(path.join(root, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
