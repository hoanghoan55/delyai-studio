const clean = (value, max = 1200) => String(value || '').trim().slice(0, max);

export function createBriefIntake(brief, parts = {}) {
  if (!parts || typeof parts !== 'object' || Array.isArray(parts)) parts = {};
  return {
    subject: clean(parts.subject || brief, 2400),
    audience: clean(parts.audience),
    outcome: clean(parts.outcome),
    pending: null,
    complete: false,
  };
}

export function nextBriefQuestion(intake) {
  if (!intake.subject) return { field: 'subject', text: 'Video này nói về chủ đề hoặc sản phẩm nào?' };
  if (!intake.audience) return { field: 'audience', text: 'Video này hướng tới người xem nào là chính?', options: [
    'Người mới bắt đầu muốn học lập trình', 'Lập trình viên hoặc đội ngũ sản phẩm', 'Sinh viên và người học công nghệ', 'Khán giả phổ thông yêu công nghệ',
  ] };
  if (!intake.outcome) return { field: 'outcome', text: 'Sau khi xem, bạn muốn người xem hiểu điều gì hoặc làm gì?', options: [
    'Hiểu nguyên lý hoạt động cơ bản', 'Biết cách sử dụng hoặc bắt đầu thử', 'So sánh lựa chọn để quyết định', 'Nhớ các ý chính và chia sẻ lại',
  ] };
  return null;
}

export function completeBrief(intake) {
  return [
    `Chủ đề/yêu cầu: ${clean(intake.subject, 2400)}`,
    `Người xem: ${clean(intake.audience)}`,
    `Điều cần hiểu hoặc hành động sau khi xem: ${clean(intake.outcome)}`,
  ].join('\n');
}

export function applyBriefAnswer(intake, message) {
  const field = intake.pending;
  if (!['subject', 'audience', 'outcome'].includes(field)) return intake;
  const answer = String(message || '').trim().replace(/^Chọn:\s*/i, '');
  return { ...intake, [field]: clean(answer, field === 'subject' ? 2400 : 1200), pending: null };
}
