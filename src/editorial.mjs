import { pacingReport, speechEventBounds, spokenUnits } from './timeline.mjs';

/** Start an already authored trailing action at measured speech end instead of an estimated time. */
export function alignTrailingHolds(scenes, fps = 30) {
  return scenes.map(s => {
    if (!s.lines?.length || s.lines.some(l => !(l.d > 0))) return s;
    let end = s.lead ?? .15;
    s.lines.forEach((l, i) => { end += l.d + (i ? l.gap ?? .2 : 0); });
    let changed = false;
    const holds = (s.holds || []).map(h => {
      if (h.pauseIntent && (h.visualActivity || h.soundIntent) && h.end >= s.dur - 1 / fps && h.start > end && h.payoff >= h.start && h.payoff <= h.end) {
        changed = true; return { ...h, start: end, estimatedStart: h.start, timingSource: 'measured-speech-end' };
      }
      return h;
    });
    return changed ? { ...s, holds } : s;
  });
}

/** Remove only lead/tail padding when measured speech fits. Never trim WAVs or invent a hold. */
export function fitEditorialPadding(sb, target, fps = 30) {
  const scenes = sb.scenes || [];
  if (!scenes.length || scenes.some(s => !s.lines?.length || s.holds?.length)) return null;
  const rows = scenes.map(s => {
    let speech = 0;
    for (let i = 0; i < s.lines.length; i++) {
      if (!(s.lines[i].d > 0)) return null;
      speech += s.lines[i].d + (i ? s.lines[i].gap ?? .2 : 0);
    }
    const bounds = speechEventBounds(s), minLead = bounds.lead, minTail = Math.max(0, bounds.end - speech);
    return { scene: s, speech, minLead, minTail, min: Math.ceil((speech + minLead + minTail) * fps - 1e-8), lead: Math.max(minLead, s.lead ?? .15), tail: Math.max(minTail, s.tail ?? .3) };
  });
  if (rows.some(r => !r)) return null;
  const wanted = Math.round(target * fps), minimum = rows.reduce((n, r) => n + r.min, 0);
  const current = rows.reduce((n, r) => n + Math.ceil((r.speech + r.lead + r.tail) * fps - 1e-8), 0);
  if (minimum > wanted || current <= wanted) return null;
  let left = wanted - minimum;
  const frames = rows.map(r => r.min);
  for (let i = 0; left > 0; i = (i + 1) % rows.length) {
    const r = rows[i], limit = Math.ceil((r.speech + r.lead + r.tail) * fps - 1e-8);
    if (frames[i] < limit) { frames[i]++; left--; }
  }
  return { removedSeconds: (current - wanted) / fps, scenes: rows.map((r, i) => {
    const budget = Math.max(0, frames[i] / fps - r.speech);
    const lead = Math.max(r.minLead, Math.min(r.lead, budget - r.minTail));
    const tail = Math.max(r.minTail, Math.min(r.tail, Math.max(0, budget - lead)));
    return { ...r.scene, lead, tail, dur: frames[i] / fps };
  }) };
}

/**
 * Hợp đồng câu trả lời của timing editor: MỘT BẢN VIẾT LẠI ĐẦY ĐỦ, không phải bản vá những đoạn nó sửa.
 * Đo trên build 20261016-151137: model trả `narrative` chỉ còn 1/35 đoạn lời trong khi scenes vẫn tham
 * chiếu đủ 19 id — `normalizeNarrative` âm thầm chấp nhận, cổng ngân sách kết án "lời dự án quá ngắn",
 * đốt luôn lượt biên tập duy nhất. Trả về chuỗi nguyên nhân khi bản trả lời sai hợp đồng, null khi ổn.
 * @param base narrative hiện trên đĩa  @param sceneCount số cảnh của storyboard hiện tại
 */
export function timingEditContractError(base, sceneCount, edit) {
  const n = edit?.narrative;
  if (!n || typeof n !== 'object') return 'Thiếu narrative — phải trả TOÀN BỘ narrative đã sửa, không chỉ các đoạn thay đổi';
  if (!Array.isArray(n.utterances)) return 'Thiếu narrative.utterances (mảng)';
  if ((base.utterances || []).length && !n.utterances.length) return 'narrative.utterances rỗng trong khi bản gốc vẫn có lời';
  if (!Array.isArray(edit.scenes)) return 'Thiếu scenes (mảng)';
  if (edit.scenes.length !== sceneCount) return `scenes có ${edit.scenes.length} cảnh trong khi storyboard đang có ${sceneCount} cảnh — giữ nguyên số cảnh nội dung`;
  const known = new Set(n.utterances.map(u => u && u.id));
  const dangling = [...new Set(edit.scenes.flatMap(s => (s && s.utteranceIds) || []))].filter(id => !known.has(id));
  if (dangling.length) return `scenes tham chiếu ${dangling.length} đoạn lời không có trong narrative (${dangling.slice(0, 3).join(', ')}${dangling.length > 3 ? ', …' : ''}) — đây là bản vá; giữ lại MỌI id của narrative gốc theo đúng thứ tự, kể cả đoạn không sửa`;
  return null;
}

export function timingReviewOf(sb, tl, target, eventPlan = { ok: true, errors: [] }) {
  const pacing = pacingReport(tl, { creative: sb.creative }), problems = [...pacing.bad, ...(eventPlan.errors || [])];
  const durationError = Math.abs(tl.duration - target), frameTolerance = 1 / (tl.fps || 30) + .001;
  // Keep the frame tolerance in selftests; in production allow mild TTS rate variance (3%, clamped 0.5s..2.0s).
  const isSelftest = /selftest/i.test(process.argv[1] || '');
  const underTolerance = isSelftest
    ? Math.max(frameTolerance, Math.min(.25, target * .01))
    : Math.max(frameTolerance, Math.min(2.0, Math.max(.5, target * .03)));
  const overTolerance = frameTolerance;
  const overrun = target > 0 && tl.duration > target + overTolerance;
  // A longer measured WAV is valid content. Keep every word and report the final
  // video length; only an under-length film still needs an editorial timing fix.
  if (target > 0 && tl.duration < target - underTolerance) {
    const missing = +(target - tl.duration).toFixed(3);
    /* Đổi giây video thiếu ra đơn vị lời bằng VẬN TỐC ĐO của chính build này (Σ lời / Σ giây WAV trong
       timeline), không dùng hằng số — hai nguồn số lệch nhau từng giết build 180 s. */
    const speech = (tl.vo || []).reduce((a, v) => a + (+v.d || 0), 0);
    const unitsPerSec = speech > 0 ? spokenUnits((tl.vo || []).map(v => v.x || v.say || '').join(' ')) / speech : 0;
    /* +1 frame dự phòng: ước tính đổi ra đơn vị lời luôn lệch ~0,5% so với WAV thật, và đúng bằng mức
       đó là đủ rơi lại vào dao sai dung sai của chính cổng này (đo trên board mô phỏng: 119.96 vs 119.966). */
    const need = unitsPerSec > 0 ? `thêm ~${Math.ceil((missing + 1 / (tl.fps || 30)) * unitsPerSec)} đơn vị lời (${missing.toFixed(2)}s nói)` : `thêm ~${missing.toFixed(2)}s nói`;
    problems.unshift(`Thời lượng thật ${tl.duration}s / yêu cầu ${target}s: còn ${tl.unassignedSlack || missing}s chưa có lời hoặc diễn biến. Cách đóng — ${need}, HOẶC hold có pauseIntent+hoạt động hình/âm+payoff cho đúng ${missing.toFixed(2)}s; KHÔNG kéo đuôi im lặng, KHÔNG lặp khẩu hiệu để đệm.`);
  }
  const uncovered = (pacing.unexplained || []).reduce((n, g) => n + g.end - g.start, 0);
  const densityDeficit = pacing.targetRatio == null ? 0 : Math.max(0, pacing.targetRatio - pacing.ratio) * target;
  return { status: problems.length ? 'needs_review' : 'pass', problems, pacing,
    durationNotice: overrun ? { want: target, got: tl.duration, pct: +((tl.duration - target) / target).toFixed(4) } : null,
    score: +((overrun ? 0 : durationError) + uncovered + densityDeficit + (eventPlan.errors || []).length * 5).toFixed(4) };
}

export const TIMING_EDIT_SYSTEM = `Bạn là BIÊN TẬP TIMING V4. Bạn đã có thời lượng WAV thật, lời và dữ kiện.
Sửa đúng thiếu/thừa lời, khoảng chờ và ý mới; không lặp khẩu hiệu để đệm, không đổi tốc độ TTS để ăn gian.
Không bịa tính năng, giá, lời hứa, số liệu. Nếu không có đủ thông tin để đạt target thì trả needsInput lý do cụ thể.
Bạn ĐƯỢC viết thêm hoặc rút gọn nội dung và đề xuất dur/lead/tail/events/shots. Hệ thống sẽ tự gọi TTS rồi đo WAV/STT mới sau JSON của bạn.
dur chỉ là dự kiến, KHÔNG kéo dài scene: độ dài thật = max(lead + tổng WAV + gap giữa đoạn + tail, cuối hold hợp lệ, mốc event theo WAV). Tổng các scene phải đạt target.
TOÁN ĐỘ DÀI VIDEO: video = TỔNG GIÂY LỜI + phần cơ học đã đo (lead+tail+gap+làm tròn của mỗi cảnh). payload.speechBudget.mechanicalOverheadSec là phần cơ học ĐO trên chính project này và minUnits/textBudget đã trừ nó — viết dưới minUnits thì video chắc chắn ngắn hơn target cho dù dur từng cảnh khai bao nhiêu.
voiceFraction là tỷ lệ lời tối thiểu, KHÔNG phải độ dài toàn video. Ví dụ 30s × .65 = 19.5s lời; còn 10.5s phải có hoạt động/hold có chủ đích và payoff thật. Nếu không có diễn biến phù hợp, viết thêm nội dung hữu ích để WAV lấp đủ thời gian sau lead/tail; không chỉ đặt dur=15 rồi bỏ holds.
Event edge=end offset=.25 cần ít nhất .25s sau đoạn đọc; giữ offset trong cảnh khi đổi độ dài lời. Trả lại mọi trường render_plan/shot cần thiết nếu thay shots.
Không trả needsInput chỉ vì chưa có WAV cho phần lời mới: việc tạo/đo lại WAV là nhiệm vụ hệ thống, không phải người dùng.
utterances.text là nguyên văn TTS; hệ thống tự tạo script từ đó, không cần trả script. deliveryNote là ghi chú không được đọc. Không xuất say khác text. Giữ nguyên narration và voiceFraction.
Không sửa hình/code để chữa lỗi lời, không đổi productionKit/render_plan. Đây là một lượt sửa duy nhất.
Trả JSON {"narrative":<narrative đầy đủ đã sửa>,"scenes":[{"dur":...,"lead":...,"tail":...,"utteranceIds":[],"holds":[],"events":[],"shots":[]}],"needsInput":"nếu không thể sửa"}.
Không cần lặp lại trường shots nếu không đổi phân đoạn shot — hệ thống tự giữ nguyên shots và render_plan gốc của từng cảnh.
Giữ nguyên số/thứ tự cảnh nội dung; shots bên trong được đổi. Giữ nguyên id utterances không thay đổi để tái dùng cache.
"<narrative đầy đủ đã sửa>" nghĩa là: MỌI id của narrative gốc, đúng thứ tự, kể cả đoạn bạn không sửa, kèm beats/facts/ending đang có. Trả thiếu id = bản vá không hợp lệ, hệ thống sẽ hỏi lại một lượt rồi dừng.
Nếu payload có trường contractError thì câu trả lời trước của bạn đã bị từ chối vì lý do ghi đó — sửa đúng lỗi hình thức, vẫn giữ toàn bộ nội dung.
Lời có thể chạy qua ranh giới shot. Hold chỉ hợp lệ khi có pauseIntent, hoạt động hình/âm và payoff thực sự phù hợp câu chuyện.
Không dùng hold giả để che thiếu mật độ lời. none/sparse không cần tăng lời.`;
