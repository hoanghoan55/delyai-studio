/** Evidence-based status. Technical validity is independent of editorial/art/audio approval. */
export function productionReport(m = {}, { mp4Exists = false, mp4Size = 0 } = {}) {
  const v = m.validation, critic = m.critique;
  const reviewed = !!critic && !critic.error && Array.isArray(critic.problems);
  const issues = reviewed ? critic.problems.filter(p => p.severity !== 'info') : [];
  const layoutIssues = issues.filter(p => /bố cục|chữ|đè|che|mép|lề|UI|layout|overlap|screen/i.test(p.problem));
  /* 'info' trong storyReview là ghi chú ngân sách (lời hơi vượt trần, sẽ quyết bằng WAV đo được) —
     nó không được giữ cả cột biên tập ở needs_review forever, nếu không lệnh chặn chỉ dời chỗ. */
  const storyIssues = (m.storyReview?.issues || []).filter(p => p.severity !== 'info');
  /* pacing / timingReview / eventPlan chỉ CÓ SỐ SAU khi đã có WAV + timeline. Trước đó "chưa đo" là
     thứ tự bước, không phải lỗi — gộp chung vào needs_review làm model dịch ra "hệ thống vẫn báo vượt
     ngân sách, chưa thể tiếp tục" rồi DỪNG giữa pipeline (đo 18/10: project 30s kẹt 5 lượt narrative vì
     chênh 1,1s lời, trong khi cột biên tập đỏ chỉ vì chưa tới lượt đo). */
  const editorialOk = m.pacing?.ok === true && !storyIssues.length && m.timingReview?.status !== 'needs_review'
    && m.eventPlan?.ok !== false;
  const editorialEvidence = !!(m.pacing || m.timingReview || m.eventPlan || storyIssues.length);
  const editorial = editorialOk ? 'pass' : editorialEvidence ? 'needs_review' : 'pending';
  const exportVerified = mp4Exists && m.render?.verified === true && m.render.version === (m.versions || 0)
    && m.render.size === mp4Size && m.render.frames > 0 && m.render.seconds > 0;
  return {
    schemaVersion: 4,
    technical: v ? (v.ok ? 'pass' : 'fail') : 'unreviewed', editorial,
    motion: v?.motionAudit ? (v.motionAudit.ok ? 'pass' : 'fail') : 'unreviewed',
    layout: v?.ok ? ((v.warns || []).length || layoutIssues.length ? 'reviewed_with_issues' : 'reviewed_clear') : 'unreviewed',
    art: reviewed ? (issues.length ? 'reviewed_with_issues' : 'reviewed_clear') : 'unreviewed',
    audio: m.audioReview?.status === 'measured' && m.audioReview.version === (m.versions || 0)
      ? m.audioReview.warnings?.length ? 'measured_with_issues' : 'measured' : 'unreviewed',
    audioComposition: 'unreviewed',
    export: m.exportAttempt?.failed ? 'export_failed' : exportVerified ? 'rendered' : 'not_rendered',
    exportQA: exportVerified ? (m.qa?.ok === true ? 'pass' : m.qa?.ok === false ? 'fail' : 'unreviewed') : 'unreviewed',
    artifactExists: mp4Exists,
    reviewScope: { motion: 'seek/order determinism; not artistic motion quality', layout: 'runtime diagnostics and reported visual layout issues', audio: m.audioReview?.scope || 'stems not measured; composition requires listening' },
    reviewReasons: [...(m.pacing?.bad || []), ...issues.map(p => `cảnh ${p.scene}: ${p.problem}`),
      ...storyIssues.map(p => p.problem), ...(m.timingReview?.problems || []), ...(m.eventPlan?.errors || []),
      ...(m.audioReview?.warnings || []), ...(m.reviewLoop?.status === 'needs_review' ? ['Vòng sửa hình đã dừng: ' + (m.reviewLoop.stop || 'còn vấn đề cần duyệt')] : []),
      ...(!m.pacing ? ['Biên tập/timing sẽ đo sau khi có WAV + timeline — chưa tới lượt, không phải hàng rào, cứ tiếp tục bước kế tiếp'] : []),
      ...(!reviewed ? ['Mỹ thuật sẽ review sau khi có bản dựng — chưa tới lượt, không phải hàng rào'] : [])],
  };
}

/** Nhãn chữ cho cột biên tập khi nói với người/model: 'pending' mà in trần thì bị đọc thành "chưa đạt". */
export const editorialLabel = s => s === 'pending' ? 'chưa tới lượt đo' : s;

export function productionSummary(p) {
  return `technical ${p.technical === 'pass' ? 'PASS' : p.technical} · motion ${p.motion} · biên tập ${editorialLabel(p.editorial)} · mỹ thuật ${p.art} · âm thanh ${p.audio} · ${p.export === 'rendered' ? 'đã xuất MP4; QA ' + p.exportQA : p.export === 'export_failed' ? 'xuất MP4 thất bại' : 'đã có project/preview nếu technical PASS, chưa xuất MP4 được xác minh'}`;
}
